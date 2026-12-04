package com.petrotrend.PetroTrend.repositories;

import com.petrotrend.PetroTrend.dto.FuelPriceFilter;
import com.petrotrend.PetroTrend.entities.FuelPrice;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jdbc.core.JdbcAggregateOperations;
import org.springframework.data.relational.core.query.Criteria;
import org.springframework.data.relational.core.query.Query;

@RequiredArgsConstructor
class FuelPriceRepositoryImpl implements FuelPriceRepositoryCustom {

    private final JdbcAggregateOperations jdbcAggregateOperations;

    @Override
    public Page<FuelPrice> search(final FuelPriceFilter filter, final Pageable pageable) {
        return jdbcAggregateOperations.findAll(Query.query(toCriteria(filter)), FuelPrice.class, withIdTiebreaker(pageable));
    }

    // Many readings share a date or a price; without a unique last key Postgres may order ties
    // differently per page, repeating some readings and skipping others.
    private static Pageable withIdTiebreaker(final Pageable pageable) {
        if (pageable.isUnpaged()) {
            return pageable;
        }
        return PageRequest.of(pageable.getPageNumber(), pageable.getPageSize(), pageable.getSort().and(Sort.by("id")));
    }

    private static Criteria toCriteria(final FuelPriceFilter filter) {
        Criteria criteria = Criteria.empty();
        if (filter.fuelSymbol() != null) {
            criteria = criteria.and("fuelSymbol").is(filter.fuelSymbol());
        }
        if (filter.currency() != null) {
            criteria = criteria.and("currency").is(filter.currency());
        }
        if (filter.from() != null) {
            criteria = criteria.and("date").greaterThanOrEquals(filter.from());
        }
        if (filter.to() != null) {
            criteria = criteria.and("date").lessThanOrEquals(filter.to());
        }
        return criteria;
    }
}
